import '#core/web/lib/zod-config.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createQueryClient } from '#core/web/lib/query.ts';
import { applyStoredTheme } from '#core/web/lib/theme.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ShellSessionProvider } from '#core/web/ui/shell-frame.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter, leaveExpiredSession } from '#web/lib/router.ts';
import { themes } from './styles/themes.ts';
import './styles/app.css';

// Composition root of the frontend (ADR 0040): query client, router, error texts, notices (ToastProvider renders them).
const queryClient = createQueryClient({
  onUnauthenticated: () => {
    leaveExpiredSession(router);
  },
});
const router = createAppRouter(queryClient);

// The stored theme (light/dark and the app theme from the registry) before the first render, so no light screen
// flashes.
applyStoredTheme(themes);

const root = document.getElementById('root');
if (root === null) throw new Error('Element #root ontbreekt in index.html');

createRoot(root).render(
  <StrictMode>
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          {/* Remembers whether a screen was already shown: a shell mounting later focuses the h1 (spec schillen). */}
          <ShellSessionProvider>
            <RouterProvider router={router} />
          </ShellSessionProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>
  </StrictMode>,
);
