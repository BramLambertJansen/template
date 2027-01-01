// Spec loading-and-messages: the skeletons, AsyncView while loading and messages on demand, with the real kit
// components. The dev server serves this file to the open page, so it runs beside the app with its styles and its copy
// of React. Template only, like the test.
import { createElement as h, Fragment, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

/**
 * @typedef {{ setAttribute(name: string, value: string): void }} Host
 * @typedef {{ shape?: 'lines' | 'list' | 'card' | 'table', rows?: number, columns?: number }} Shape
 * @typedef {{ skeletons?: Shape[], realList?: boolean, view?: { answerAfter?: number }, messages?: boolean,
 *   bar?: boolean }} Spec
 */

// Through a variable: the node typecheck of e2e then leaves the web sources to their own config.
const source = (/** @type {string} */ file) => import(/* @vite-ignore */ `../../src/${file}`);
const kit = await source('web/ui/kit.ts');
const { uiTextSets } = await source('core/web/copy/ui.ts');
const { errorTexts } = await source('web/copy/errors.ts');
const { UI_LOCALES } = await source('core/shared/language.ts');
const { APP_LANGUAGE } = await source('shared/app.ts');
const language = { locale: UI_LOCALES[APP_LANGUAGE], texts: uiTextSets[APP_LANGUAGE] };

const roots = new Map();

const PEOPLE = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing'];

function RealList() {
  return h(
    kit.List,
    { 'aria-label': 'Harness people' },
    PEOPLE.map((name) =>
      h(kit.ListItem, {
        key: name,
        title: name,
        description: 'Member',
        leading: h(kit.Avatar, { name, decorative: true }),
      }),
    ),
  );
}

/** @param {{ shape: Shape }} props */
function SkeletonOf({ shape }) {
  if (kit.Skeleton === undefined) throw new Error('Skeleton is not exported by the kit');
  return h(kit.Skeleton, shape);
}

// A query as AsyncView reads it: first loading, then data.
/** @param {boolean} pending */
const queryOf = (pending) => ({
  isPending: pending,
  isError: false,
  isFetching: pending,
  data: pending ? undefined : ['loaded'],
  error: null,
  errorUpdateCount: 0,
  refetch: () => Promise.resolve(),
});

/** @param {{ pending: boolean }} props */
function View({ pending }) {
  return h(kit.AsyncView, { query: queryOf(pending), children: () => h('p', null, 'Loaded') });
}

// Hands the three functions of useToast to the test.
function Bridge() {
  const toast = kit.useToast();
  useEffect(() => {
    Reflect.set(globalThis, '__toast', toast);
  }, [toast]);
  return h(
    'div',
    null,
    h('button', { type: 'button', 'data-origin': '' }, 'Page button'),
    h('input', { 'data-field': '', 'aria-label': 'Page field' }),
  );
}

const BAR = { position: 'fixed', left: 0, right: 0, bottom: 0, height: 80, background: 'gray' };

/** @param {Spec} spec @param {boolean} pending */
function content(spec, pending) {
  if (spec.view !== undefined) return h(View, { pending });
  if (spec.messages === true)
    return h(
      Fragment,
      null,
      h(kit.ToastProvider, null, h(Bridge)),
      spec.bar === true ? h('div', { 'data-bar': '', style: BAR }) : null,
    );
  return h(
    Fragment,
    null,
    spec.realList === true ? h('div', { 'data-real': '' }, h(RealList)) : null,
    (spec.skeletons ?? []).map((shape) =>
      h('div', { key: shape.shape ?? 'lines', 'data-shape': shape.shape ?? 'lines' }, h(SkeletonOf, { shape })),
    ),
  );
}

/** @typedef {Host & import('react-dom/client').Container} Box */

// Renders into a box at the end of the body; a second call with the same id keeps the state of React.
/** @param {Box} host @param {string} id @param {Spec} spec */
export function render(host, id, spec) {
  let root = roots.get(id);
  if (root === undefined) {
    host.setAttribute('data-harness', id);
    root = createRoot(host);
    roots.set(id, root);
  }
  const draw = (/** @type {boolean} */ pending) =>
    h(kit.UiLanguageProvider, language, h(kit.ErrorTextsProvider, { texts: errorTexts }, content(spec, pending)));
  flushSync(() => {
    root.render(draw(true));
  });
  if (spec.view?.answerAfter !== undefined)
    globalThis.setTimeout(() => root.render(draw(false)), spec.view.answerAfter);
}
