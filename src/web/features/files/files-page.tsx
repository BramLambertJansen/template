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
  Text,
  useErrorText,
  useToast,
  type DataTableColumn,
  type SelectOption,
} from '#web/ui/index.ts';
import { useDeleteFile, useDownloadFile, useFiles, type FilesSearch } from './queries.ts';
import { UploadDialog } from './upload-dialog.tsx';

type FileItem = z.output<typeof fileItem>;

const columns: readonly DataTableColumn<FileItem>[] = [
  { id: 'naam', header: copy.files.name, cell: (file) => file.filename },
  { id: 'grootte', header: copy.files.size, cell: (file) => format.bytes(file.sizeBytes) },
  { id: 'geupload', header: copy.files.uploadedAt, cell: (file) => format.date(file.createdAt) },
];

const sortOptions: readonly SelectOption[] = FILE_SORTS.map((sort) => ({ value: sort, label: copy.files.sorts[sort] }));

interface RowActionsProps {
  readonly file: FileItem;
  readonly busy: boolean;
  readonly onDelete: (file: FileItem) => void;
}

function RowActions({ file, busy, onDelete }: RowActionsProps) {
  const download = useDownloadFile();
  const toast = useToast();
  const errorText = useErrorText();
  return (
    <Inline gap="sm">
      <Button
        variant="ghost"
        busy={download.isPending}
        disabled={busy}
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
        disabled={busy}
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

// Search field and sort order, kept in the URL (files/AC-37).
function FilesToolbar({ search }: { readonly search: FilesSearch }) {
  const list = useListSearch();
  return (
    <ListToolbar
      searchLabel={copy.files.search}
      searchHint={copy.files.searchHint}
      query={search.q ?? ''}
      onQueryChange={list.setQuery}
      sortLabel={copy.files.sort}
      sort={search.sort ?? filesSearch.defaultSort}
      sortOptions={sortOptions}
      onSortChange={list.setSort}
      onClear={list.clear}
    />
  );
}

interface FilesListProps {
  readonly files: ReturnType<typeof useFiles>;
  readonly searching: boolean;
  readonly emptyRef: RefObject<HTMLDivElement | null>;
  readonly tableRef: RefObject<HTMLDivElement | null>;
  readonly onDelete: (file: FileItem) => void;
}

// While the rows belong to the previous search (isPlaceholderData), an empty result shows the loading text and not an
// empty state of the other kind (files/AC-38).
function FilesList({ files, searching, emptyRef, tableRef, onDelete }: FilesListProps) {
  const stale = files.isPlaceholderData;
  return (
    <AsyncView
      query={files}
      isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
      emptyContent={
        stale ? (
          <Text size="sm" tone="muted" aria-live="polite">
            {copy.files.loading}
          </Text>
        ) : (
          <div ref={emptyRef} tabIndex={-1}>
            <EmptyState title={searching ? copy.files.emptyFiltered : copy.files.empty} />
          </div>
        )
      }
    >
      {(data) => {
        const rows = uniqueById(data.pages.flatMap((page) => page.items));
        return (
          <div ref={tableRef} className="flex min-w-0 flex-col gap-4">
            <Text size="sm" tone="muted" aria-live="polite">
              {stale ? copy.files.loading : copy.files.shown(rows.length, files.hasNextPage)}
            </Text>
            <DataTable
              label={copy.files.title}
              busy={stale}
              rows={rows}
              getRowId={(file) => file.id}
              columns={columns}
              actionsLabel={copy.files.actions}
              rowActions={(file) => <RowActions file={file} busy={stale} onDelete={onDelete} />}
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
      }}
    </AsyncView>
  );
}

// /bestanden (spec bestandsopslag): own files with search and sort, loading, empty and error through AsyncView; upload in
// a dialog.
export function FilesPage() {
  // The router leaves invalid keys from the URL in place: parse again before use.
  const search = filesSearch.web.parse(useSearch({ from: '/_app/bestanden' }));
  const files = useFiles(search);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<FileItem | null>(null);
  const rows = files.data?.pages.flatMap((page) => page.items) ?? [];
  const focus = useFocusAfterDelete(files.data !== undefined && rows.length === 0);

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
      <FilesToolbar search={search} />
      <FilesList
        files={files}
        searching={search.q !== undefined}
        emptyRef={focus.emptyState}
        tableRef={focus.table}
        onDelete={setDeleting}
      />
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
