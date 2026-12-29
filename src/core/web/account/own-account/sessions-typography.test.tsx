import { accountTexts } from '../../copy/account.ts';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { TestAccountProvider } from '../testing.tsx';
import { SessionsSection } from './sessions-section.tsx';

afterEach(cleanup);

const SESSIONS = [
  {
    id: 's1',
    device: 'Chrome on Windows',
    createdAt: '2026-10-11T08:00:00Z',
    lastActiveAt: '2026-10-11T09:00:00Z',
    current: true,
  },
  {
    id: 's2',
    device: 'Safari on iOS',
    createdAt: '2026-10-11T08:00:00Z',
    lastActiveAt: '2026-10-11T09:00:00Z',
    current: false,
  },
];

function Sessions() {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => Promise.resolve({ items: SESSIONS }) });
  return <SessionsSection sessions={sessions} />;
}

function show() {
  render(
    <ErrorTextsProvider texts={{}}>
      <TestAccountProvider>
        <QueryClientProvider client={new QueryClient()}>
          <Sessions />
        </QueryClientProvider>
      </TestAccountProvider>
    </ErrorTextsProvider>,
  );
}

// typografie-en-layout/AC-8 (the source requirement without font-/text-/ml- classes is in
// test/ui/typography-and-layout.test.ts)
test('typografie-en-layout/AC-8: the device name and "This device" are separate spans in an Inline with gap-2', async () => {
  show();
  const device = await screen.findByText('Chrome on Windows');
  const row = device.closest('tr');
  expect(row).not.toBeNull();
  const label = within(row ?? document.body).getByText(accountTexts.account.sessions.current);

  expect(device).not.toBe(label);
  expect(device.tagName).toBe('SPAN');
  expect(label.tagName).toBe('SPAN');
  expect(device.classList.contains('font-medium')).toBe(true);
  expect(label.classList.contains('text-muted-foreground')).toBe(true);
  expect(label.classList.contains('ml-2')).toBe(false);
  const inline = device.parentElement;
  expect(label.parentElement).toBe(inline);
  expect(inline?.tagName).toBe('DIV');
  expect([...(inline?.classList ?? [])]).toEqual(expect.arrayContaining(['flex', 'flex-row', 'flex-wrap', 'gap-2']));
});

// typografie-en-layout/AC-8
test('typografie-en-layout/AC-8: another session shows only the device name, without "This device"', async () => {
  show();
  const device = await screen.findByText('Safari on iOS');
  const row = device.closest('tr');
  expect(within(row ?? document.body).queryByText(accountTexts.account.sessions.current)).toBeNull();
  expect(device.parentElement?.classList.contains('flex-wrap')).toBe(true);
  expect(screen.getAllByText(accountTexts.account.sessions.current)).toHaveLength(1);
});
