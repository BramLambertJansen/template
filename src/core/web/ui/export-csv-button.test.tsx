import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { toCsv, type CsvColumn } from './csv.ts';
import { ExportCsvButton } from './export-csv-button.tsx';

interface Person {
  readonly name: string;
  readonly roleLabel: string;
}

const rows: readonly Person[] = [
  { name: 'Anna de Vries', roleLabel: 'User' },
  { name: 'Bert Jansen', roleLabel: 'Administrator' },
];
const columns: readonly CsvColumn<Person>[] = [
  { header: 'Name', value: (row) => row.name },
  { header: 'Role', value: (row) => row.roleLabel },
];
const DONE = uiTexts.exportCsvDone;
const FAILED = uiTexts.exportCsvFailed;

interface Clicked {
  readonly download: string;
  readonly href: string;
  readonly connected: boolean;
  readonly element: HTMLAnchorElement;
}

let blobs: Blob[] = [];
let clicks: Clicked[] = [];
const create = vi.fn((blob: Blob) => {
  blobs.push(blob);
  return `blob:test/${String(blobs.length)}`;
});
const revoke = vi.fn();

beforeEach(() => {
  blobs = [];
  clicks = [];
  create.mockClear();
  revoke.mockClear();
  Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true, writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true, writable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ download: this.download, href: this.href, connected: this.isConnected, element: this });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function button(name = uiTexts.exportCsv): HTMLElement {
  return screen.getByRole('button', { name });
}

test('csv-export/AC-6: one Blob with CSV type and toCsv content, one anchor click, anchor gone, URL released afterwards', async () => {
  vi.useFakeTimers();
  render(<ExportCsvButton rows={rows} columns={columns} filename="example-data" />);
  fireEvent.click(button());
  expect(blobs).toHaveLength(1);
  const blob = blobs[0];
  expect(blob?.type).toBe('text/csv;charset=utf-8');
  // Compare bytes: Blob.text() drops the BOM.
  const bytes = new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0));
  expect([...bytes]).toStrictEqual([...new TextEncoder().encode(toCsv(rows, columns))]);
  expect(clicks).toHaveLength(1);
  const click = clicks[0];
  expect(click?.download).toBe('example-data.csv');
  expect(click?.href).toBe('blob:test/1');
  expect(click?.connected).toBe(true);
  expect(click?.element.isConnected).toBe(false);
  expect(document.querySelector('a[download]')).toBeNull();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test/1');
});

test.each([
  ['report', 'report.csv'],
  [' report.csv ', 'report.csv'],
  ['Report.CSV', 'Report.CSV'],
])('csv-export/AC-7: file name %j becomes %j', (filename, expected) => {
  render(<ExportCsvButton rows={rows} columns={columns} filename={filename} />);
  fireEvent.click(button());
  expect(clicks.map((click) => click.download)).toStrictEqual([expected]);
});

test('csv-export/AC-7: an empty file name, empty columns or an empty header throws during render', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<ExportCsvButton rows={rows} columns={columns} filename="  " />)).toThrow();
  expect(() => render(<ExportCsvButton rows={rows} columns={[]} filename="report" />)).toThrow();
  expect(() =>
    render(<ExportCsvButton rows={rows} columns={[{ header: ' ', value: (row) => row.name }]} filename="report" />),
  ).toThrow();
  expect(create).not.toHaveBeenCalled();
});

test('csv-export/AC-9: after a successful export the status is there and the alert is empty', () => {
  render(<ExportCsvButton rows={rows} columns={columns} filename="report" />);
  expect(screen.getByRole('status').textContent).toBe('');
  expect(screen.getByRole('alert').textContent).toBe('');
  fireEvent.click(button());
  expect(screen.getByRole('status').textContent).toBe(DONE);
  expect(screen.getByRole('alert').textContent).toBe('');
});

test('csv-export/AC-9: a throwing value function gives the alert, no status and no anchor click', () => {
  const failing: readonly CsvColumn<Person>[] = [
    {
      header: 'Name',
      value: () => {
        throw new Error('broken');
      },
    },
  ];
  render(<ExportCsvButton rows={rows} columns={failing} filename="report" />);
  fireEvent.click(button());
  expect(screen.getByRole('alert').textContent).toBe(FAILED);
  expect(screen.getByRole('status').textContent).toBe('');
  expect(clicks).toHaveLength(0);
});

test('csv-export/AC-9: a failing createObjectURL gives the alert; the next click replaces the notice', () => {
  create.mockImplementationOnce(() => {
    throw new Error('no URL');
  });
  render(<ExportCsvButton rows={rows} columns={columns} filename="report" />);
  fireEvent.click(button());
  expect(screen.getByRole('alert').textContent).toBe(FAILED);
  expect(screen.getByRole('status').textContent).toBe('');
  expect(clicks).toHaveLength(0);
  fireEvent.click(button());
  expect(screen.getByRole('alert').textContent).toBe('');
  expect(screen.getByRole('status').textContent).toBe(DONE);
  create.mockImplementationOnce(() => {
    throw new Error('no URL');
  });
  fireEvent.click(button());
  expect(screen.getByRole('status').textContent).toBe('');
  expect(screen.getByRole('alert').textContent).toBe(FAILED);
});

test('csv-export/AC-9: own label, doneLabel and errorLabel replace the default texts', () => {
  create.mockImplementationOnce(() => {
    throw new Error('no URL');
  });
  render(
    <ExportCsvButton
      rows={rows}
      columns={columns}
      filename="report"
      label="Download list"
      doneLabel="List ready."
      errorLabel="List failed."
    />,
  );
  fireEvent.click(button('Download list'));
  expect(screen.getByRole('alert').textContent).toBe('List failed.');
  fireEvent.click(button('Download list'));
  expect(screen.getByRole('status').textContent).toBe('List ready.');
});

test('csv-export/AC-10: disabled is native disabled and yields no Blob or download', () => {
  render(<ExportCsvButton rows={rows} columns={columns} filename="report" disabled />);
  const target = button();
  expect(target).toHaveProperty('disabled', true);
  fireEvent.click(target);
  expect(create).not.toHaveBeenCalled();
  expect(clicks).toHaveLength(0);
});

// Enter and Space activate a native button with a click; jsdom does not simulate that activation, the e2e does.
test('csv-export/AC-10: a native button of type button, one Tab stop, and the focus stays after the export', () => {
  render(<ExportCsvButton rows={rows} columns={columns} filename="report" />);
  const target = button();
  expect(target.tagName).toBe('BUTTON');
  expect(target.getAttribute('type')).toBe('button');
  expect(target.tabIndex).toBe(0);
  target.focus();
  fireEvent.click(target);
  expect(clicks).toHaveLength(1);
  expect(document.activeElement).toBe(target);
});
