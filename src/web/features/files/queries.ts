import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '#web/lib/api.ts';
import { toStartRequest } from './upload-schema.ts';

// Bestanden (spec bestandsopslag): lijst per pagina met cursor; elke mutatie haalt daarna de werkelijke lijst op.
export const fileKeys = {
  all: ['files'] as const,
  list: () => [...fileKeys.all, 'list'] as const,
};

const firstPage: string | null = null;

export function useFiles() {
  return useInfiniteQuery({
    queryKey: fileKeys.list(),
    queryFn: ({ pageParam }) => api.call('GET /files', pageParam === null ? {} : { cursor: pageParam }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor,
  });
}

// Eén mutatie, één bezig-staat: starten, het bestand naar de signed URL, afronden. Ook na een fout de werkelijke lijst (een
// eerdere stap kan al geslaagd zijn; een pending-rij staat niet in de lijst en verloopt).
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

// Download: een kortlevende URL ophalen en ernaar navigeren in hetzelfde tabblad (attachment laat de pagina staan). Een intussen
// verwijderd bestand geeft NOT_FOUND; dan de lijst opnieuw.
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

// Verwijderen: wacht op de bijgewerkte lijst, zodat de focus daarna naar de tabel of de lege staat kan.
export function useDeleteFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call('DELETE /files/:id', { id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  });
}
