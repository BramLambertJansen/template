import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTablePage } from '#core/web/lib/table-page.ts';
import { api, uploadFile } from '#web/lib/api.ts';
import { toStartRequest } from './upload-schema.ts';

// Files (spec bestandsopslag): list by page number; every mutation then fetches the actual list.
export const fileKeys = {
  all: ['files'] as const,
  list: (search: { readonly page?: number | undefined }) => [...fileKeys.all, 'list', search] as const,
};

// Only the page goes to the API: the screen has no search field, so a `q` in the address must not hide files.
export function useFiles(page: number | undefined) {
  return useQuery(
    useTablePage({
      search: { page },
      queryKey: fileKeys.list,
      fetchPage: (asked) => api.call('GET /files', asked),
    }),
  );
}

// One mutation, one busy state: start, the file to the signed URL, finish. Also after an error the actual list (an
// earlier step may already have succeeded; a pending row is not in the list and expires).
export function useUploadFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const started = await api.call('POST /files', toStartRequest(file));
      await uploadFile(started.upload, file);
      return api.call('POST /files/:id/complete', { id: started.id });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  });
}

// Download: fetch a short-lived URL and navigate to it in the same tab (attachment leaves the page in place). A file
// deleted in the meantime gives NOT_FOUND; then the list again.
export function useDownloadFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { url } = await api.call('GET /files/:id/download', { id });
      window.location.assign(url);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  });
}

// Delete: waits for the updated list, so the focus can then go to the table or the empty state.
export function useDeleteFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /files/:id', { id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  });
}
