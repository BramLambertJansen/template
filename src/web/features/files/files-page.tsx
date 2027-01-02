import { useSearch } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { useSameUser } from '#core/web/account/queries.ts';
import { filesSearch, type fileItem } from '#shared/contracts/files.ts';
import { copy } from '#web/copy/ui.ts';
import {
  AsyncView,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PagedView,
  PageHeader,
  RowActions,
  Skeleton,
  useErrorText,
  useFormat,
  useToast,
  type DataTableColumn,
} from '#web/ui/index.ts';
import { useDeleteFile, useDownloadFile, useFiles } from './queries.ts';
import { UploadDialog } from './upload-dialog.tsx';

type FileItem = z.output<typeof fileItem>;

function useColumns(): readonly DataTableColumn<FileItem>[] {
  const format = useFormat();
  return [
    { id: 'naam', header: copy.files.name, cell: (file) => file.filename },
    { id: 'grootte', header: copy.files.size, cell: (file) => format.bytes(file.sizeBytes) },
    { id: 'geupload', header: copy.files.uploadedAt, cell: (file) => format.date(file.createdAt) },
  ];
}

function FileActions({
  file,
  busy,
  onDelete,
}: {
  readonly file: FileItem;
  readonly busy: boolean;
  readonly onDelete: (file: FileItem) => void;
}) {
  const toast = useToast();
  const errorText = useErrorText();
  const download = useDownloadFile();
  const sameUser = useSameUser();
  // mutateAsync, as the callbacks of mutate() are not called once the row has left the page. The message is only for
  // the user who started the download (another tab may sign in meanwhile).
  const start = () => {
    const stillSignedIn = sameUser();
    download.mutateAsync(file.id).catch((error: unknown) => {
      if (stillSignedIn()) toast.error(errorText(error));
    });
  };
  return (
    <RowActions
      label={copy.files.rowActions(file.filename)}
      busy={busy}
      shown={[{ label: copy.files.download, icon: Download, onSelect: start, busy: download.isPending }]}
      menu={[
        {
          label: copy.files.delete,
          onSelect: () => {
            onDelete(file);
          },
        },
      ]}
    />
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

// /bestanden (spec bestandsopslag): own files with loading, empty and error through AsyncView; page numbers through
// PagedView (spec page-buttons); upload in a dialog.
export function FilesPage() {
  // The router leaves invalid keys from the URL in place (it merges the search of the parent): clean again before use.
  const { page } = filesSearch.web.parse(useSearch({ strict: false }));
  const files = useFiles(page);
  const columns = useColumns();
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<FileItem | null>(null);
  const focus = useFocusAfterDelete(files.data?.items.length === 0);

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
      <AsyncView
        query={files}
        skeleton={<Skeleton shape="table" columns={columns.length + 1} values={columns.length - 1} />}
        isEmpty={(data) => data.items.length === 0}
        emptyContent={
          <div ref={focus.emptyState} tabIndex={-1}>
            <EmptyState title={copy.files.empty} />
          </div>
        }
      >
        {(data) => (
          <PagedView label={copy.files.title} result={data} busy={files.isPlaceholderData}>
            <div ref={focus.table} className="flex min-w-0 flex-col">
              <DataTable
                label={copy.files.title}
                rows={data.items}
                getRowId={(file) => file.id}
                columns={columns}
                actionsLabel={copy.files.actions}
                rowActions={(file) => <FileActions file={file} busy={files.isPlaceholderData} onDelete={setDeleting} />}
                busy={files.isPlaceholderData}
              />
            </div>
          </PagedView>
        )}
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
