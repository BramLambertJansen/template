// Spec ui-data-display, "Cards on the phone": tables that no screen and no example of /design-system shows (ticks from
// the start, empty, wide values, a skeleton, many rows with a bar) with the real kit components. The dev server serves
// this file to the open page, so it runs beside the app with its styles and its copy of React. Template only, like the
// test.
import { Download, Eye, Pencil } from 'lucide-react';
import { createElement as h, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

/**
 * @typedef {{ setAttribute(name: string, value: string): void, getAttribute(name: string): string | null }} Host
 * @typedef {{ kind?: 'data' | 'raw' | 'skeleton', count?: number, columns?: number, values?: number, cards?: boolean,
 *   selected?: string[], bulk?: boolean, empty?: boolean, sortable?: boolean, actions?: number, nulls?: boolean,
 *   rich?: boolean, caption?: string, more?: boolean, inside?: 'card' | 'dialog' }} Spec
 * @typedef {{ id: string, name: string }} Row
 */

// Through a variable: the node typecheck of e2e then leaves the web sources to their own config.
const source = (/** @type {string} */ file) => import(/* @vite-ignore */ `../../src/${file}`);
const kit = await source('web/ui/kit.ts');
const { uiTextSets } = await source('core/web/copy/ui.ts');
const { UI_LOCALES } = await source('core/shared/language.ts');
const { APP_LANGUAGE } = await source('shared/app.ts');
const language = { locale: UI_LOCALES[APP_LANGUAGE], texts: uiTextSets[APP_LANGUAGE] };

const roots = new Map();
const ICONS = [Eye, Download, Pencil];
const NAMES = ['View', 'Download', 'Edit'];

const rowsOf = (/** @type {number} */ count) =>
  Array.from({ length: count }, (_, index) => ({ id: `r${index + 1}`, name: `Record ${index + 1}` }));

/** @param {Spec} spec */
function columnsOf(spec) {
  const column = (
    /** @type {string} */ id,
    /** @type {string} */ header,
    /** @type {(row: Row) => unknown} */ cell,
  ) => ({ id, header, cell, sortable: spec.sortable === true && id !== 'note' });
  const plain = [column('name', 'Name', (row) => row.name), column('team', 'Team', () => 'North')];
  if (spec.nulls === true) return [...plain, column('note', 'Note', () => null), column('city', 'City', () => 'Delft')];
  if (spec.rich === true)
    return [
      ...plain,
      column('code', 'Code', () => 'x'.repeat(80)),
      column('done', 'Done', () => h(kit.Checkbox, { label: 'Done' })),
      column('photo', 'Photo', () =>
        h(kit.Image, { src: '/gallery-landscape.svg', alt: 'Mountains', width: 320, height: 200 }),
      ),
    ];
  if (spec.cards === false)
    return [...plain, ...[1, 2, 3, 4, 5, 6].map((n) => column(`extra-${n}`, `Extra ${n}`, () => 'A longer value'))];
  return plain;
}

/** @param {{ spec: Spec }} props */
function Data({ spec }) {
  const [selected, setSelected] = useState(spec.selected ?? []);
  const [count, setCount] = useState(spec.count ?? 3);
  const [sort, setSort] = useState(null);
  const shown = (spec.actions ?? 0) > 0;
  const table = h(kit.DataTable, {
    label: 'Harness rows',
    rows: spec.empty === true ? [] : rowsOf(count),
    getRowId: (/** @type {Row} */ row) => row.id,
    columns: columnsOf(spec),
    cards: spec.cards,
    caption: spec.caption,
    ...(spec.sortable === true ? { sort, onSortChange: setSort } : {}),
    ...(spec.selected === undefined
      ? {}
      : {
          selection: {
            selectedIds: selected,
            onSelectionChange: setSelected,
            selectionLabel: (/** @type {Row} */ row) => `Select ${row.name}`,
            selectAllLabel: 'Select all visible records',
          },
        }),
    ...(shown
      ? {
          actionsLabel: 'Commands',
          rowActions: (/** @type {Row} */ row) =>
            h(kit.RowActions, {
              label: `Actions for ${row.name}`,
              shown: NAMES.slice(0, spec.actions).map((label, index) => ({
                label,
                icon: ICONS[index],
                onSelect: () => undefined,
              })),
            }),
        }
      : {}),
    ...(spec.more === true
      ? {
          loadMore: {
            hasMore: count === (spec.count ?? 3),
            loading: false,
            onLoadMore: () => setCount(count + 2),
            label: 'Load more',
            loadingLabel: 'Loading…',
          },
        }
      : {}),
  });
  if (spec.bulk !== true) return table;
  return h(
    'div',
    { className: 'flex flex-col gap-3' },
    table,
    h(
      kit.BulkActions,
      {
        selectedCount: selected.length,
        summary: `${selected.length} selected`,
        label: 'Bulk actions',
        clearLabel: 'Clear selection',
        onClear: () => setSelected([]),
        placement: 'bottom',
      },
      h(kit.Button, null, 'Process'),
    ),
  );
}

// A Table of the app's own, without cards: it stays a table.
function Raw() {
  const cells = [1, 2, 3, 4, 5, 6, 7, 8];
  return h(
    kit.Table,
    { label: 'Harness rows' },
    h(
      kit.TableHeader,
      null,
      h(
        kit.TableRow,
        null,
        cells.map((n) => h(kit.TableHead, { key: n }, `Column ${n}`)),
      ),
    ),
    h(
      kit.TableBody,
      null,
      h(
        kit.TableRow,
        null,
        cells.map((n) => h(kit.TableCell, { key: n }, 'A longer value')),
      ),
    ),
  );
}

// A sentence in a cell that wraps, beside a value that does not: both wrap on a card.
function Wrapping() {
  return h(
    kit.Table,
    { label: 'Sentences', cards: true },
    h(
      kit.TableBody,
      null,
      h(
        kit.TableRow,
        null,
        h(kit.TableCell, null, 'Anna'),
        h(
          kit.TableCell,
          { label: 'About', wrap: true },
          'Works on Mondays and answers the telephone at the front desk.',
        ),
        h(kit.TableCell, { label: 'Address' }, 'anna.vaughan.with.a.very.long.address@example.test'),
      ),
    ),
  );
}

/** @param {Spec} spec */
function content(spec) {
  if (spec.kind === 'raw') return h(Raw);
  if (spec.kind === 'skeleton')
    return h(kit.Skeleton, { shape: 'table', columns: spec.columns, values: spec.values, cards: spec.cards });
  const data = h(Data, { spec });
  if (spec.inside === 'card') return h(kit.Card, null, h(kit.CardContent, null, data));
  if (spec.inside === 'dialog') return h('dialog', { open: true }, data);
  return spec.rich === true ? h('div', { className: 'flex flex-col gap-3' }, data, h(Wrapping)) : data;
}

/** @typedef {Host & import('react-dom/client').Container} Box */

// Renders into a box that the test made; a second call with the same id keeps the state of React.
/** @param {Box} host @param {string} id @param {Spec} spec */
export function render(host, id, spec) {
  let root = roots.get(id);
  if (root === undefined) {
    host.setAttribute('data-harness', id);
    root = createRoot(host);
    roots.set(id, root);
  }
  flushSync(() => {
    root.render(h(kit.UiLanguageProvider, language, content(spec)));
  });
}
