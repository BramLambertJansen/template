import { uiTexts } from '../copy/ui.ts';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, createApiClient } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { ErrorReference } from './error-reference.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = '3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64';

function referenceText(text: string) {
  return screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === text);
}

function clipboard(writeText: (value: string) => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
}

test('foutreferentie/AC-9: copying puts exactly the id on the clipboard and reports success; the button is a native button', async () => {
  const write = vi.fn(() => Promise.resolve());
  clipboard(write);
  render(<ErrorReference error={new ApiError('INTERNAL_ERROR', 500, id)} />);
  expect(referenceText(`${uiTexts.errorReference} ${id}`)).toBeDefined();
  const button = screen.getByRole('button', { name: uiTexts.copyErrorReference });
  // Enter and Space activate a native <button type="button"> themselves (R-UI-06); the click is the same path.
  expect(button.tagName).toBe('BUTTON');
  expect(button.getAttribute('type')).toBe('button');
  button.focus();
  fireEvent.click(button);
  await screen.findByText(uiTexts.errorReferenceCopied);
  expect(write).toHaveBeenCalledExactlyOnceWith(id);
  expect(document.activeElement).toBe(button);
});

test('foutreferentie/AC-9: a refused clipboard reports the error and the reference stays visible', async () => {
  clipboard(() => Promise.reject(new Error('denied')));
  render(<ErrorReference error={new ApiError('INTERNAL_ERROR', 500, id)} />);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.copyErrorReference }));
  await screen.findByText(uiTexts.copyFailed);
  expect(referenceText(`${uiTexts.errorReference} ${id}`)).toBeDefined();
});

test.each([
  ['an ApiError below 500', new ApiError('NOT_FOUND', 404, id)],
  ['an ApiError 500 without id', new ApiError('INTERNAL_ERROR', 500)],
  ['a plain error', Object.assign(new Error('x'), { status: 500, requestId: id })],
  ['no error', undefined],
])('without the condition for a reference ErrorReference renders nothing: %s', (_, error) => {
  const { container } = render(<ErrorReference error={error} />);
  expect(container.childElementCount).toBe(0);
});

test('foutreferentie/AC-15: of an error body with message, stack and detail only the requestId reaches the DOM', async () => {
  const contract = { method: 'GET', path: '/items', input: z.object({}).strict(), output: z.null() } as const;
  const client = createApiClient<readonly [typeof contract]>();
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        Response.json(
          { code: 'INTERNAL_ERROR', requestId: id, message: 'secret', stack: 'secret', detail: 'secret' },
          { status: 500 },
        ),
      ),
    ),
  );
  function Example() {
    const query = useQuery({
      queryKey: ['secret'],
      queryFn: () => client.call(`${contract.method} ${contract.path}`, {}),
      retry: false,
    });
    return (
      <>
        <AsyncView query={query}>{() => null}</AsyncView>
        {query.error === null ? null : <ErrorReference error={query.error} />}
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Example />
    </QueryClientProvider>,
  );
  await screen.findAllByText(
    (_, element) => element?.tagName === 'P' && element.textContent === `${uiTexts.errorReference} ${id}`,
  );
  expect(document.body.textContent).not.toContain('secret');
  expect(document.body.textContent).not.toContain('INTERNAL_ERROR');
  expect(document.body.textContent).not.toContain('500');
});
