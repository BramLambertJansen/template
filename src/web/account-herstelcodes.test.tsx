import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// Spec accountbeheer-uitbreiding, accounts/AC-27: the "Herstelcodes" section on /account is present only when tweestap
// is true, regardless of the role. The API is mocked here (the real flow is in e2e/backup-codes.spec.ts).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(role: 'user' | 'admin', twoFactor: boolean) {
  vi.stubGlobal('fetch', (url: string) => {
    if (url.startsWith('/api/me/sessions')) return Promise.resolve(new Response(JSON.stringify({ items: [] })));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          id: 'u1',
          name: 'Anna de Vries',
          email: 'anna@example.test',
          role: role,
          twoFactor: twoFactor,
        }),
      ),
    );
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [accountPaths.account] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
}

async function sectionTitles(): Promise<string[]> {
  await screen.findByRole('textbox', { name: copy.account.name.label });
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

const { title, submit } = copy.account.backupCodes;

describe('/account: section Recovery codes (accounts/AC-27)', () => {
  test('accounts/AC-27: a user with twoFactor true sees the section Recovery codes', async () => {
    show('user', true);

    expect(await sectionTitles()).toContain(title);
    expect(screen.getByRole('button', { name: submit })).toBeTruthy();
  });

  test('accounts/AC-27: a user with twoFactor false does not see the section', async () => {
    show('user', false);

    expect(await sectionTitles()).not.toContain(title);
  });

  test('accounts/AC-27: an admin with twoFactor false does not see the section (the role does not decide)', async () => {
    show('admin', false);

    expect(await sectionTitles()).not.toContain(title);
  });

  test('accounts/AC-27: an admin with twoFactor true sees the section', async () => {
    show('admin', true);

    expect(await sectionTitles()).toContain(title);
  });
});
