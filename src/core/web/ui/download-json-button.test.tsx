import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { coreErrorTexts } from '../copy/errors.ts';
import { DownloadJsonButton } from './download-json-button.tsx';

// Spec privacy, part B (OV-3, privacy/AC-10 in the browser via e2e/me-export.spec.ts): the button fetches only on a
// click, downloads one JSON blob under the given name, shows busy, done (status) and an error (alert) with the text of
// the code.
const LABELS = { label: accountTexts.account.export.download, busyLabel: uiTexts.busy, doneLabel: 'Done.' };

let blobs: Blob[] = [];
let names: string[] = [];

beforeEach(() => {
  blobs = [];
  names = [];
  Object.defineProperty(URL, 'createObjectURL', {
    value: (blob: Blob) => {
      blobs.push(blob);
      return 'blob:test/1';
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('loads only on a click and downloads the data as JSON under the name, with a done status', async () => {
  const load = vi.fn(() => Promise.resolve({ naam: 'Anna' }));
  render(<DownloadJsonButton load={load} filename="mijn-gegevens-2026-12-01.json" {...LABELS} />);
  expect(load).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).toBeNull();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: LABELS.label }));
    await Promise.resolve();
  });

  expect(load).toHaveBeenCalledTimes(1);
  expect(names).toStrictEqual(['mijn-gegevens-2026-12-01.json']);
  expect(blobs).toHaveLength(1);
  expect(blobs[0]?.type).toContain('application/json');
  expect(JSON.parse(await (blobs[0] ?? new Blob()).text())).toStrictEqual({ naam: 'Anna' });
  expect(screen.getByRole('status').textContent).toBe(LABELS.doneLabel);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('without .json the name gets the extension added', async () => {
  render(<DownloadJsonButton load={() => Promise.resolve([])} filename="export" {...LABELS} />);

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: LABELS.label }));
    await Promise.resolve();
  });

  expect(names).toStrictEqual(['export.json']);
});

test('while loading the button is busy with the busy text', async () => {
  let resolve: (value: unknown) => void = () => undefined;
  const load = () =>
    new Promise<unknown>((done) => {
      resolve = done;
    });
  render(<DownloadJsonButton load={load} filename="x.json" {...LABELS} />);

  act(() => {
    fireEvent.click(screen.getByRole('button', { name: LABELS.label }));
  });

  const button = screen.getByRole('button', { name: LABELS.busyLabel });
  expect(button.getAttribute('aria-busy')).toBe('true');
  await act(async () => {
    resolve({});
    await Promise.resolve();
  });
  expect(screen.getByRole('button', { name: LABELS.label }).getAttribute('aria-busy')).not.toBe('true');
});

test('an error gives the text of the error code as an alert, no download and no done status', async () => {
  const load = () => Promise.reject(Object.assign(new Error('secret'), { code: 'RATE_LIMITED' }));
  render(<DownloadJsonButton load={load} filename="x.json" {...LABELS} />);

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: LABELS.label }));
    await Promise.resolve();
  });

  expect(names).toStrictEqual([]);
  expect(screen.getByRole('alert').textContent).toBe(coreErrorTexts.RATE_LIMITED);
  expect(screen.queryByRole('status')).toBeNull();
});
