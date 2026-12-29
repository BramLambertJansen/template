import { uiTexts } from '#core/web/copy/ui.ts';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import * as ui from '#web/ui/kit.ts';
import { DataDisplayExamples } from './data-display-examples.tsx';
import { exampleTarget } from './example-targets.ts';

afterEach(cleanup);

test('csv-export/AC-11: ExportCsvButton and toCsv come from the barrel src/web/ui/kit.ts', () => {
  expect(typeof ui.ExportCsvButton).toBe('function');
  expect(ui.toCsv([], [{ header: 'Name', value: (row: string) => row }])).toBe('﻿Name');
  // Types exist only at compile time: these assignments fail in typecheck if the barrel does not export them.
  const column: ui.CsvColumn<string> = { header: 'Name', value: (row) => row };
  const props: ui.ExportCsvButtonProps<string> = { rows: [], columns: [column], filename: 'empty' };
  expect(props.columns).toStrictEqual([column]);
});

test('csv-export/AC-11: the example is inside #example-data-table, before the table', () => {
  expect(exampleTarget('ExportCsvButton')).toStrictEqual({
    names: ['DataTable', 'DataTableHeading', 'ExportCsvButton'],
    id: 'example-data-table',
    section: 'gegevens',
    text: 'Search, filter, sort, select and load local rows; export the rows shown as CSV.',
  });
  const { container } = render(<DataDisplayExamples />);
  const section = container.querySelector('#example-data-table');
  if (!(section instanceof HTMLElement)) throw new Error('#example-data-table is missing');
  const button = within(section).getByRole('button', { name: uiTexts.exportCsv });
  const table = within(section).getByRole('region', { name: 'Example data' });
  expect(button.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
