import { useRouter, useRouterState, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { TableAnswer } from '../../shared/table-search.ts';
import { useListSearch, withPage } from '../lib/list-search.ts';
import { Button } from './button.tsx';
import { followInternalLink } from './internal-link.ts';
import { useFormat, useUiTexts } from './ui-language.tsx';

export interface PagedViewProps {
  // What is paged, as the table is called.
  readonly label: string;
  readonly result: Pick<TableAnswer, 'page' | 'pageSize' | 'total'>;
  // The rows still belong to the previous address: query.isPlaceholderData.
  readonly busy: boolean;
  readonly children: ReactNode;
}

// The first and the last page, the current one and its neighbours; null where numbers are missing in between.
function shownPages(page: number, pages: number): (number | null)[] {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((number) => number >= 1 && number <= pages)
    .sort((left, right) => left - right);
  return shown.flatMap((number, index) => (number - (shown[index - 1] ?? 0) > 1 ? [null, number] : [number]));
}

function Range({ result, busy }: Pick<PagedViewProps, 'result' | 'busy'>) {
  const texts = useUiTexts();
  const format = useFormat();
  const { page, pageSize, total } = result;
  if (busy) return texts.loading;
  if (total.count === 0) return '';
  const count = format.number(total.count);
  return texts.pageRange(
    format.number((page - 1) * pageSize + 1),
    format.number(Math.min(page * pageSize, total.count)),
    total.more ? texts.moreThan(count) : count,
  );
}

interface PageLinksProps {
  readonly label: string;
  readonly page: number;
  readonly pages: number;
  readonly onChoose: () => void;
  // The ref of every link, to notice that the one with the focus goes.
  readonly watch: (node: HTMLAnchorElement) => () => void;
}

interface PageLinkProps {
  readonly target: number;
  readonly name: string;
  // Only a number has it: previous and next are not a page of their own.
  readonly current?: boolean;
  readonly disabled?: boolean;
  readonly children: ReactNode;
  readonly links: Pick<PageLinksProps, 'onChoose' | 'watch'>;
}

// A link in the look of a button: it changes the address, so opening it in a new tab works.
function PageLink({ target, name, current, disabled, children, links }: PageLinkProps) {
  const router = useRouter();
  const list = useListSearch();
  const { href } = router.buildLocation({ to: '.', search: (prev: Record<string, unknown>) => withPage(prev, target) });
  const variant = current === undefined ? 'outline' : current ? 'primary' : 'ghost';
  return (
    <Button asChild variant={variant} size="icon" disabled={disabled ?? false}>
      <a
        ref={links.watch}
        href={href}
        aria-label={name}
        aria-current={current === true ? 'page' : undefined}
        onClick={(event) => {
          followInternalLink(event, undefined, () => {
            list.setPage(target, { replace: false });
            links.onChoose();
          });
        }}
      >
        {children}
      </a>
    </Button>
  );
}

// Under `sm` the numbers make way for "Page 2 of 12": only classes decide, so the address is the same on every width.
function PageLinks({ label, page, pages, ...links }: PageLinksProps) {
  const texts = useUiTexts();
  const format = useFormat();
  // The hrefs follow the address, also when only another parameter changes.
  useRouterState({ select: (state) => state.location.href });
  const previous = Math.max(page - 1, 1);
  const next = Math.min(page + 1, pages);
  const numbers = shownPages(page, pages);
  return (
    <nav aria-label={texts.pagesOf(label)} className="w-full sm:w-auto">
      <ul className="flex items-center justify-between gap-1 sm:flex-wrap sm:justify-end">
        <li key="previous">
          <PageLink target={previous} name={texts.previousPage} disabled={page === 1} links={links}>
            <ChevronLeft aria-hidden="true" />
          </PageLink>
        </li>
        <li key="compact" className="text-sm sm:hidden">
          {texts.pageOf(format.number(page), format.number(pages))}
        </li>
        {numbers.map((number, index) =>
          number === null ? (
            <li key={index === 1 ? 'gap-start' : 'gap-end'} aria-hidden="true" className="hidden px-1 sm:block">
              …
            </li>
          ) : (
            <li key={number} className="hidden sm:block">
              <PageLink
                target={number}
                name={texts.page(format.number(number))}
                current={number === page}
                links={links}
              >
                {format.number(number)}
              </PageLink>
            </li>
          ),
        )}
        <li key="next">
          <PageLink target={next} name={texts.nextPage} disabled={page === pages} links={links}>
            <ChevronRight aria-hidden="true" />
          </PageLink>
        </li>
      </ul>
    </nav>
  );
}

// A page that no longer exists: the address gets the page of the answer, in place of the history entry. Only when the
// router is at rest, so that the address and `busy` belong to the same navigation.
function CorrectedAddress({ page, busy }: { readonly page: number; readonly busy: boolean }) {
  const address = useRouterState({ select: (state) => (state.status === 'idle' ? state.location.search : null) });
  // Also follows the matched search, from which the screen made its query.
  useSearch({ strict: false });
  const { setPage } = useListSearch();
  useEffect(() => {
    if (busy || address === null) return;
    const asked: unknown = 'page' in address ? address.page : undefined;
    if ((asked ?? 1) !== page) setPage(page, { replace: true });
  });
  return null;
}

// A screen test with one page needs no router, so this is only drawn when there is one.
function AddressCorrection(props: { readonly page: number; readonly busy: boolean }) {
  const router: unknown = useRouter({ warn: false });
  return router ? <CorrectedAddress {...props} /> : null;
}

// After choosing a page the top of what is paged comes to the top of the window. A focused page button that is no longer
// drawn hands its focus to the range; a focus elsewhere stays where it is.
function usePagingFocus() {
  const top = useRef<HTMLDivElement>(null);
  const range = useRef<HTMLParagraphElement>(null);
  const lost = useRef(false);
  // React detaches a ref before it removes the element, so here the focus is still on it.
  const watch = useCallback((node: HTMLAnchorElement) => {
    return () => {
      if (node === document.activeElement) lost.current = true;
    };
  }, []);
  useLayoutEffect(() => {
    if (!lost.current) return;
    lost.current = false;
    range.current?.focus();
  });
  const onChoose = () => {
    top.current?.scrollIntoView({ block: 'start' });
  };
  return { top, range, watch, onChoose };
}

/** @purpose Page numbers under a table or blocks, with the range shown. Also: pagination, pager, previous, next page. */
export function PagedView({ label, result, busy, children }: PagedViewProps) {
  const { top, range, watch, onChoose } = usePagingFocus();
  const pages = Math.ceil(result.total.count / result.pageSize);
  return (
    <div ref={top} className="flex min-w-0 flex-col gap-4">
      {children}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <p
          ref={range}
          role="status"
          tabIndex={-1}
          className="rounded-button text-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Range result={result} busy={busy} />
        </p>
        {pages > 1 ? (
          <PageLinks label={label} page={result.page} pages={pages} watch={watch} onChoose={onChoose} />
        ) : null}
      </div>
      <AddressCorrection page={result.page} busy={busy} />
    </div>
  );
}
