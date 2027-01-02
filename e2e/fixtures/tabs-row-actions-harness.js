// Spec tabs-and-row-actions: states that no example of /design-system shows (nothing chosen, a chosen tab that goes,
// a row action that opens a dialog, two rows close together) with the real kit components. The dev server serves this
// file to the open page, so it runs beside the app with its styles and its copy of React. Template only, like the test.
import { Download, Eye } from 'lucide-react';
import { createElement as h, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

/**
 * @typedef {{ setAttribute(name: string, value: string): void, getAttribute(name: string): string | null }} Host
 * @typedef {{ label: string, items: { id: string, label: string, disabled?: boolean }[], value?: string,
 *   defaultValue?: string }} TabsSpec
 * @typedef {{ name: string, dots: string }} Row
 * @typedef {{ shown: { label: string, icon: 'view' | 'download' }[], menu: string[], confirm?: string,
 *   wide?: boolean, rows?: Row[], row?: Row, tabs?: TabsSpec[] }} Spec
 */

// Through a variable: the node typecheck of e2e then leaves the web sources to their own config.
const source = (/** @type {string} */ file) => import(/* @vite-ignore */ `../../src/${file}`);
const kit = await source('web/ui/kit.ts');
const { uiTextSets } = await source('core/web/copy/ui.ts');
const { UI_LOCALES } = await source('core/shared/language.ts');
const { APP_LANGUAGE } = await source('shared/app.ts');
const language = { locale: UI_LOCALES[APP_LANGUAGE], texts: uiTextSets[APP_LANGUAGE] };

const ICONS = { view: Eye, download: Download };
const roots = new Map();

// Every action that runs is written on the host, so the test can read it.
const ran = (/** @type {Host} */ host, /** @type {string} */ name) => () => {
  host.setAttribute('data-ran', `${host.getAttribute('data-ran') ?? ''}${name};`);
};

/** @param {{ spec: TabsSpec }} props */
function TabsOf({ spec }) {
  const [value, setValue] = useState(spec.value);
  const choice = spec.value === undefined ? { defaultValue: spec.defaultValue } : { value, onValueChange: setValue };
  const items = spec.items.map((item) => ({ ...item, content: h('p', null, `Panel ${item.label}`) }));
  return h(kit.Tabs, { label: spec.label, items, ...choice });
}

/** @param {{ host: Host, spec: Spec, row: Row }} props */
function Actions({ host, spec, row }) {
  const [asking, setAsking] = useState(false);
  if (kit.RowActions === undefined) throw new Error('RowActions is not exported by the kit');
  const shown = spec.shown.map((action) => ({
    label: action.label,
    icon: ICONS[action.icon],
    onSelect: ran(host, `${action.label} ${row.name}`),
  }));
  const menu = spec.menu.map((label) => ({
    label,
    onSelect: () => {
      ran(host, `${label} ${row.name}`)();
      if (spec.confirm !== undefined) setAsking(true);
    },
  }));
  return h(
    'div',
    null,
    h(kit.RowActions, { label: row.dots, shown, menu }),
    spec.confirm === undefined
      ? null
      : h(kit.ConfirmDialog, {
          open: asking,
          onOpenChange: setAsking,
          title: spec.confirm,
          description: row.name,
          confirmLabel: spec.confirm,
          onConfirm: () => setAsking(false),
        }),
  );
}

// wide: extra columns that do not wrap, so the frame of the table scrolls sideways.
/** @param {{ host: Host, spec: Spec }} props */
function TableOf({ host, spec }) {
  const extra = spec.wide === true ? [1, 2, 3, 4, 5, 6, 7, 8] : [];
  return h(kit.DataTable, {
    label: 'Harness rows',
    // A table that scrolls, also on a phone, is what a wide one is for.
    ...(spec.wide === true ? { cards: false } : {}),
    rows: spec.rows,
    getRowId: (/** @type {Row} */ row) => row.name,
    columns: [
      { id: 'name', header: 'Name', cell: (/** @type {Row} */ row) => row.name },
      ...extra.map((n) => ({
        id: `extra-${n}`,
        header: `Extra ${n}`,
        cell: () => h('span', { style: { whiteSpace: 'nowrap' } }, 'A value that does not wrap'),
      })),
    ],
    actionsLabel: 'Commands',
    rowActions: (/** @type {Row} */ row) => h(Actions, { host, spec, row }),
  });
}

/** @param {Host} host @param {Spec} spec */
function content(host, spec) {
  if (spec.tabs !== undefined) return spec.tabs.map((tabs) => h(TabsOf, { key: tabs.label, spec: tabs }));
  if (spec.row !== undefined) return h(Actions, { host, spec, row: spec.row });
  return h(TableOf, { host, spec });
}

// Renders into a box at the end of the body; a second call with the same id keeps the state of React.
/** @typedef {Host & import('react-dom/client').Container} Box */

/** @param {Box} host @param {string} id @param {Spec} spec */
export function render(host, id, spec) {
  let root = roots.get(id);
  if (root === undefined) {
    host.setAttribute('data-harness', id);
    root = createRoot(host);
    roots.set(id, root);
  }
  flushSync(() => {
    root.render(h(kit.UiLanguageProvider, language, content(host, spec)));
  });
}
