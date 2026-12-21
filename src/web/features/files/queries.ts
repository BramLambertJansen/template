import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { filesSearch } from '#shared/contracts/files.ts';
import { api, uploadFile } from '#web/lib/api.ts';
import { toStartRequest } from './upload-schema.ts';

// Files (spec bestandsopslag): list per page with cursor; every mutation then fetches the actual list.
export const fileKeys = {
  all: ['files'] as const,
  list: (search: FilesSearch) => [...fileKeys.all, 'list', search] as const,
};

export type FilesSearch = z.output<typeof filesSearch.web>;

const firstPage: string | null = null;

// Search and sort values are in the query key: every change starts at the first page; the previous rows stay until the
// answer is there (spec bestandsopslag, part D).
export function useFiles(search: FilesSearch) {
  return useInfiniteQuery({
    queryKey: fileKeys.list(search),
    queryFn: ({ pageParam }) =>
      api.call('GET /files', { ...search, ...(pageParam === null ? {} : { cursor: pageParam }) }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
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
